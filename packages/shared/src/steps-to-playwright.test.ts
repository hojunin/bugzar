/**
 * P2 — stepsToPlaywright contract (docs/roadmap/p2-copy-as-test.md).
 * Locator priority: testId > role+accessible-name > ariaLabel alone > short
 * text > bare tag + refine-me TODO. Masked input values must never appear in
 * generated output. Determinism (no Date/random) and TypeScript-parse
 * validity are both pinned.
 */

import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { ReproAction } from './repro-actions';
import { type StepsToPlaywrightOptions, stepsToPlaywright } from './steps-to-playwright';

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

describe('stepsToPlaywright — template frame', () => {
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

describe('stepsToPlaywright — per-action codegen', () => {
  it('click with testId → page.getByTestId(…).click()', () => {
    const out = stepsToPlaywright([CLICK]);
    expect(out).toContain(`await page.getByTestId('submit-btn').click();`);
  });

  it('click with role + accessible name → page.getByRole(…, { name }).click()', () => {
    const action: ReproAction = {
      kind: 'click',
      t: 100,
      target: { tag: 'button', text: 'Pay now', role: 'button', interactive: true, specific: true },
    };
    const out = stepsToPlaywright([action]);
    expect(out).toContain(`await page.getByRole('button', { name: 'Pay now' }).click();`);
  });

  it('click with ariaLabel only → page.getByLabel(…).click()', () => {
    const action: ReproAction = {
      kind: 'click',
      t: 100,
      target: {
        tag: 'div',
        text: '',
        ariaLabel: 'Close dialog',
        interactive: false,
        specific: true,
      },
    };
    const out = stepsToPlaywright([action]);
    expect(out).toContain(`await page.getByLabel('Close dialog').click();`);
  });

  it('click with short text only → page.getByText(…, { exact: true }).click()', () => {
    const action: ReproAction = {
      kind: 'click',
      t: 100,
      target: { tag: 'span', text: 'Continue', interactive: false, specific: false },
    };
    const out = stepsToPlaywright([action]);
    expect(out).toContain(`await page.getByText('Continue', { exact: true }).click();`);
  });

  it('click with no identity → page.locator(tag) + a TODO comment to refine', () => {
    const action: ReproAction = {
      kind: 'click',
      t: 100,
      target: { tag: 'div', text: '', interactive: false, specific: false },
    };
    const out = stepsToPlaywright([action]);
    expect(out).toContain(`await page.locator('div').click();`);
    expect(out).toContain('// TODO: refine this locator');
  });

  it('type action → locator.fill(value) with quotes/newlines escaped', () => {
    const action: ReproAction = {
      kind: 'type',
      t: 100,
      target: { tag: 'input', text: '', testId: 'email', interactive: true, specific: true },
      value: "o'brien\nsecond line",
      masked: false,
    };
    const out = stepsToPlaywright([action]);
    expect(out).toContain(`await page.getByTestId('email').fill('o\\'brien\\nsecond line');`);
  });

  it('masked type action → env-var placeholder; the raw value NEVER appears in output', () => {
    const action: ReproAction = {
      kind: 'type',
      t: 100,
      target: { tag: 'input', text: '', testId: 'password', interactive: true, specific: true },
      value: 'THE-SECRET-PASSWORD',
      masked: true,
    };
    const out = stepsToPlaywright([action]);
    expect(out).not.toContain('THE-SECRET-PASSWORD');
    expect(out).toContain(`await page.getByTestId('password').fill(process.env.TEST_INPUT ?? '');`);
    expect(out).toContain('masked input');
  });

  it('navigate action mid-session → page.goto with the captured href', () => {
    const action: ReproAction = { kind: 'navigate', t: 500, href: 'https://app.example.com/next' };
    const out = stepsToPlaywright([action]);
    expect(out).toContain(`await page.goto('https://app.example.com/next');`);
  });

  it('failedRequest option → waitForResponse skeleton + method/url/status hint comment', () => {
    const out = stepsToPlaywright([], {
      failedRequest: { method: 'POST', url: '/api/checkout', status: 500 },
    });
    expect(out).toContain('// TODO: assert the failure — observed POST /api/checkout → 500');
    expect(out).toContain(
      `await page.waitForResponse((res) => res.url().includes('/api/checkout') && res.status() === 500);`,
    );
  });

  it('failedRequest with a null status (transport error) omits the status equality check', () => {
    const out = stepsToPlaywright([], {
      failedRequest: { method: 'GET', url: '/api/flaky', status: null },
    });
    expect(out).toContain('a transport error');
    expect(out).toContain(`await page.waitForResponse((res) => res.url().includes('/api/flaky'));`);
  });

  it('escapes a newline in the failedRequest hint comment so it stays on one commented line', () => {
    const out = stepsToPlaywright([], {
      failedRequest: { method: 'POST', url: '/api/checkout\nconsole.log(1)', status: 500 },
    });
    const hintLine = out.split('\n').find((l) => l.includes('TODO: assert the failure'));
    expect(hintLine).toBeDefined();
    expect(hintLine).toContain('\\n'); // literal backslash-n, not a real newline
    expect(hintLine?.trim().startsWith('//')).toBe(true);
  });

  it('generated output for click/type/failed-request fixtures parses as TypeScript (0 diagnostics)', () => {
    const fixtures: [ReproAction[], StepsToPlaywrightOptions?][] = [
      [[CLICK]],
      [
        [
          {
            kind: 'type',
            t: 100,
            target: { tag: 'input', text: '', testId: 'pw', interactive: true, specific: true },
            value: 'it\'s "quoted"\nmultiline',
            masked: false,
          },
        ],
      ],
      [[], { failedRequest: { method: 'POST', url: '/x', status: 500 } }],
      [[], { failedRequest: { method: 'POST', url: '/x\nconsole.log(1)', status: 500 } }],
    ];

    for (const [actions, opts] of fixtures) {
      const code = stepsToPlaywright(actions, opts);
      const result = ts.transpileModule(code, {
        reportDiagnostics: true,
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      });
      expect(result.diagnostics ?? []).toEqual([]);
    }
  });
});
