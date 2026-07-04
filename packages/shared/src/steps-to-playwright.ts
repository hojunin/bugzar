/**
 * P2 — Copy as Test: ReproAction[] → Playwright test template
 * (docs/roadmap/p2-copy-as-test.md).
 *
 * Emits a TEMPLATE, not a finished test: locators and action order are filled
 * in, everything a human must confirm is a `// TODO:` line. Deterministic —
 * same input, same output; no Date/random. Masked input values must NEVER
 * appear in the output.
 */

import type { ActionTarget, ReproAction } from './repro-actions';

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

/** Longest identifier-ish text worth quoting into a getByText/getByRole name. */
const MAX_TEXT_LEN = 40;

/**
 * Locator priority (docs/roadmap/p2-copy-as-test.md): testId > role+accessible-
 * name > ariaLabel alone > short text > bare tag with a refine-me TODO.
 */
function buildLocator(target: ActionTarget | null): { code: string; needsTodo: boolean } {
  if (!target) return { code: `page.locator('body')`, needsTodo: true };

  if (target.testId) {
    return { code: `page.getByTestId('${escapeSingle(target.testId)}')`, needsTodo: false };
  }

  const shortText = target.text.trim().length > 0 && target.text.length <= MAX_TEXT_LEN;
  const accessibleName = target.ariaLabel ?? (shortText ? target.text.trim() : undefined);
  if (target.role && accessibleName) {
    return {
      code: `page.getByRole('${escapeSingle(target.role)}', { name: '${escapeSingle(accessibleName)}' })`,
      needsTodo: false,
    };
  }

  if (target.ariaLabel) {
    return { code: `page.getByLabel('${escapeSingle(target.ariaLabel)}')`, needsTodo: false };
  }

  if (shortText) {
    return {
      code: `page.getByText('${escapeSingle(target.text.trim())}', { exact: true })`,
      needsTodo: false,
    };
  }

  return { code: `page.locator('${escapeSingle(target.tag)}')`, needsTodo: true };
}

const REFINE_TODO = '  // TODO: refine this locator — no stable identity was captured';

function actionToLines(action: ReproAction): string[] {
  if (action.kind === 'navigate') {
    return [`  await page.goto('${escapeSingle(action.href)}');`];
  }

  const { code, needsTodo } = buildLocator(action.target);
  const todoLine = needsTodo ? [REFINE_TODO] : [];

  if (action.kind === 'click') {
    return [...todoLine, `  await ${code}.click();`];
  }

  // type
  if (action.masked) {
    return [
      ...todoLine,
      '  // TODO: masked input — set TEST_INPUT or replace with a real value',
      `  await ${code}.fill(process.env.TEST_INPUT ?? '');`,
    ];
  }
  return [...todoLine, `  await ${code}.fill('${escapeSingle(action.value)}');`];
}

function failedRequestLines(req: NonNullable<StepsToPlaywrightOptions['failedRequest']>): string[] {
  const statusText = req.status != null ? `${req.status}` : 'a transport error';
  // escapeSingle's newline handling matters here even though this is a comment
  // line, not a string literal: a raw '\n' in method/url would split the `//`
  // comment across two physical lines, and the second line is no longer commented.
  const hint = `  // TODO: assert the failure — observed ${escapeSingle(req.method)} ${escapeSingle(req.url)} → ${statusText}`;
  const check =
    req.status != null
      ? `res.url().includes('${escapeSingle(req.url)}') && res.status() === ${req.status}`
      : `res.url().includes('${escapeSingle(req.url)}')`;
  return [hint, `  await page.waitForResponse((res) => ${check});`];
}

/** Render captured repro actions as a Playwright test template string. */
export function stepsToPlaywright(
  actions: ReproAction[],
  opts: StepsToPlaywrightOptions = {},
): string {
  const title = escapeSingle(opts.title ?? 'Reproduce captured session');
  const goto = opts.url
    ? `  await page.goto('${escapeSingle(opts.url)}');`
    : `  // TODO: set the starting URL — await page.goto('…');`;

  const actionLines = actions.flatMap(actionToLines);
  const failureLines = opts.failedRequest ? failedRequestLines(opts.failedRequest) : [];

  return [
    `import { test, expect } from '@playwright/test';`,
    ``,
    `test('${title}', async ({ page }) => {`,
    goto,
    ...actionLines,
    ...failureLines,
    `});`,
    ``,
  ].join('\n');
}
